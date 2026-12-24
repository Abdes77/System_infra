// Which platforms count as ready, in preparation or impossible, and which accounts are opened, never
// more than there are places (Q41.1217). Pure: whether a platform can be opened and every row are the
// caller's.
import { DAY_MS, millis } from './look-times.ts';
import { type ManagedPlatform, PLATFORM_RULES } from './rules.ts';

export interface ChoiceRequest {
  accountId: string;
  state:
    | 'waiting'
    | 'ready'
    | 'sending'
    | 'unknown'
    | 'made'
    | 'open'
    | 'refused'
    | 'leaving'
    | 'left';
  reason: string | null;
  /** Since when it waits for this reason (reason_since). */
  waitingSince: string | null;
  /** Who can end the reason: a staff task, a task of the tenant, or nobody. */
  waitsFor: 'staff' | 'tenant' | null;
  passedOverAt: string | null;
  wantedBy: 'choice' | 'asked';
  barredAt: string | null;
}

export interface ChoiceInput {
  now: string;
  tenant: 'off' | 'starting' | 'on' | 'stopping';
  only: ManagedPlatform | null;
  /** The provider's list; null: none is registered, or it answers null since then. */
  wanted: readonly ManagedPlatform[] | null;
  /** Null while there is no provider: then the way without one applies at once. */
  noAnswerSince: string | null;
  platforms: Readonly<
    Record<
      ManagedPlatform,
      {
        canOpen: boolean;
        request: ChoiceRequest | null;
        /** The id of an open managed or an active connected account. */
        managedAccountId: string | null;
        connectedAccountId: string | null;
      }
    >
  >;
}

export interface PlatformState {
  id: string;
  platform: ManagedPlatform;
  state: 'ready' | 'preparing' | 'not_possible';
}

export interface Choice {
  /** The answer of Q41.1217 point 4, in its order. */
  open: ManagedPlatform[];
  places: number;
  filled: number;
  /** Write a request, or begin a round again. */
  begin: ManagedPlatform[];
  /** End a request before its claim. */
  leave: ManagedPlatform[];
  /** The need platform_not_possible and the task nothing_to_open. */
  nothingToOpen: boolean;
}

const PLATFORMS = Object.keys(PLATFORM_RULES) as ManagedPlatform[];
/** Opened without a provider: these need nothing from the tenant. */
const WITHOUT_PROVIDER = ['google', 'microsoft'] as const;
const STAFF_REASONS: readonly (string | null)[] = ['slot', 'quota', 'manager', 'by_hand'];
const STAFF_WAIT_MS = DAY_MS;
const TENANT_WAIT_MS = 7 * DAY_MS;
const NO_ANSWER_MS = DAY_MS;

/**
 * Whether a request has waited too long for its present reason. It stays so until that reason ends,
 * because `waitsFor` follows from the reason. `passedOverAt` is never asked: it is an answer of these
 * rules, and one that moved the next answer would let two calls on the same facts differ.
 */
function waitedTooLong(request: ChoiceRequest | null, now: string): boolean {
  if (request?.state !== 'waiting') return false;
  const staff = STAFF_REASONS.includes(request.reason) || request.waitsFor === 'staff';
  const limit = staff ? STAFF_WAIT_MS : request.waitsFor === 'tenant' ? TENANT_WAIT_MS : null;
  if (limit === null || request.waitingSince === null) return false;
  return millis(now) - millis(request.waitingSince) >= limit;
}

/**
 * `tooLong`: by its own wait. `passed`: what counts, so without the platforms that can be opened when
 * every one of them waited too long.
 */
function passedOver(input: ChoiceInput) {
  const tooLong = new Set(
    PLATFORMS.filter((p) => waitedTooLong(input.platforms[p].request, input.now)),
  );
  const openable = PLATFORMS.filter((p) => input.platforms[p].canOpen);
  const passed = new Set(tooLong);
  if (openable.every((p) => tooLong.has(p))) for (const p of openable) passed.delete(p);
  return { tooLong, passed };
}

/** What passed_over_at becomes: the first time stays, unless it is from an earlier reason. */
function stampOf({ passedOverAt, waitingSince }: ChoiceRequest, now: string): string {
  const kept =
    passedOverAt !== null && (waitingSince === null || millis(passedOverAt) > millis(waitingSince));
  return kept ? passedOverAt : now;
}

function stateOf(
  input: ChoiceInput,
  platform: ManagedPlatform,
  passed: boolean,
): PlatformState | null {
  const { canOpen, request, managedAccountId, connectedAccountId } = input.platforms[platform];
  const account = managedAccountId ?? connectedAccountId;
  if (account !== null) return { id: account, platform, state: 'ready' };
  const preparing: PlatformState | null = request && {
    id: request.accountId,
    platform,
    state: 'preparing',
  };
  switch (request?.state) {
    case 'sending':
    case 'unknown':
    case 'made':
      return preparing;
    case 'waiting':
    case 'ready':
      if (canOpen && !passed) return preparing;
  }
  // The spec gives a platform that is impossible no id.
  return canOpen && !passed ? null : { id: '', platform, state: 'not_possible' };
}

export function platformStates(input: ChoiceInput): {
  states: PlatformState[];
  /** What passed_over_at must become; null: not passed over (any more). */
  passedOverAt: Partial<Record<ManagedPlatform, string | null>>;
} {
  const { passed } = passedOver(input);
  const states: PlatformState[] = [];
  const passedOverAt: Partial<Record<ManagedPlatform, string | null>> = {};
  for (const platform of PLATFORMS) {
    const state = stateOf(input, platform, passed.has(platform));
    if (state) states.push(state);
    const request = input.platforms[platform].request;
    if (!request) continue;
    const waits = request.state === 'waiting' || request.state === 'ready';
    if (waits || request.passedOverAt !== null) {
      passedOverAt[platform] = passed.has(platform) ? stampOf(request, input.now) : null;
    }
  }
  return { states, passedOverAt };
}

const running = (input: ChoiceInput) => input.tenant === 'starting' || input.tenant === 'on';

/** The provider has not said yet, and has not been silent long enough to go on without it. */
const awaitsProvider = (input: ChoiceInput) =>
  input.wanted === null &&
  input.noAnswerSince !== null &&
  millis(input.now) - millis(input.noAnswerSince) < NO_ANSWER_MS;

function answer(input: ChoiceInput): ManagedPlatform[] {
  if (!running(input)) return [];
  if (input.only !== null) return [input.only];
  if (input.wanted !== null) return [...new Set(input.wanted)];
  if (awaitsProvider(input)) return [];
  const { tooLong, passed } = passedOver(input);
  // Judged by each one's own wait: also when, being all there is, they do not count as passed over.
  if (WITHOUT_PROVIDER.every((p) => tooLong.has(p))) return [...WITHOUT_PROVIDER];
  const first = WITHOUT_PROVIDER.find(
    (p) => stateOf(input, p, passed.has(p))?.state !== 'not_possible',
  );
  return first ? [first] : [];
}

function count(input: ChoiceInput) {
  const open = answer(input);
  let filled = 0;
  for (const platform of PLATFORMS) {
    const { request, connectedAccountId } = input.platforms[platform];
    if (['sending', 'unknown', 'made', 'open'].includes(request?.state ?? '')) filled++;
    if (connectedAccountId !== null) filled++;
  }
  return { open, places: Math.max(1, open.length), filled };
}

/** Whether an account may be asked for now: the platform takes one, and the tenant has none there. */
function isFree(input: ChoiceInput, platform: ManagedPlatform): boolean {
  const { canOpen, request, managedAccountId, connectedAccountId } = input.platforms[platform];
  const barred = (request?.barredAt ?? null) !== null;
  return canOpen && !barred && managedAccountId === null && connectedAccountId === null;
}

/** An account is there, or a request that can still become one or that somebody has a task for. */
function isComing(input: ChoiceInput, platform: ManagedPlatform): boolean {
  const { canOpen, request, managedAccountId, connectedAccountId } = input.platforms[platform];
  if (managedAccountId !== null || connectedAccountId !== null) return true;
  switch (request?.state) {
    case undefined:
    case 'left':
    case 'refused':
      return false;
    case 'waiting':
    case 'ready':
      return canOpen || request.waitsFor !== null;
    default:
      return true;
  }
}

export function accountsToOpen(input: ChoiceInput): Choice {
  const { open, places, filled } = count(input);
  const begin =
    filled < places
      ? open.filter((platform) => {
          const state = input.platforms[platform].request?.state;
          const over = state === undefined || state === 'left' || state === 'refused';
          return over && isFree(input, platform);
        })
      : [];
  const leave = PLATFORMS.filter((platform) => {
    const request = input.platforms[platform].request;
    return request?.state === 'ready' && request.wantedBy === 'choice' && filled >= places;
  });
  // Nothing is there and nothing is coming: said, so that no tenant pays and waits unseen.
  const nothingToOpen =
    running(input) &&
    (input.only !== null || !awaitsProvider(input)) &&
    begin.length === 0 &&
    !PLATFORMS.some((platform) => isComing(input, platform));
  return { open, places, filled, begin, leave, nothingToOpen };
}

/**
 * Asked again under the locks of the claim. False says only "not now": a request ends by `leave`
 * alone, or one that was asked for would be lost with a platform that is shut for an hour.
 */
export function mayStillSend(input: ChoiceInput, platform: ManagedPlatform): boolean {
  const request = input.platforms[platform].request;
  if (request?.state !== 'ready' || !running(input) || !isFree(input, platform)) return false;
  if (request.wantedBy === 'asked') return true;
  const { places, filled } = count(input);
  return filled < places;
}
