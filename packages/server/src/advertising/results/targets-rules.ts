/**
 * The rules of targets (the places at a platform that take results): what to do next about one, when a LinkedIn
 * campaign must be tied to it, and what the answer to a tie means. Pure: no request, no row, no clock (`now` comes in).
 * TADCS10b calls these, does the one step they name and writes the row.
 */
import type { ResultKind, ResultPlatform, WireError } from './wire-shape.ts';

/** `both`: the one target of Meta and TikTok takes both kinds. */
export type TargetKind = ResultKind | 'both';

export function targetKind(platform: ResultPlatform, kind: ResultKind): TargetKind {
  return platform === 'meta' || platform === 'tiktok' ? 'both' : kind;
}

const NAMES: Readonly<Record<TargetKind, string>> = {
  qualified: 'Leads qualified',
  won: 'Customers won',
  both: 'Leads and customers',
};

/** `marker` has 12 characters and is the caller's: the name has at most 32 characters. */
export function targetName(kind: TargetKind, marker: string): string {
  return `${NAMES[kind]} ${marker}`;
}

export interface TargetRow {
  number: number;
  state: 'making' | 'ready' | 'choose' | 'gone';
  platformId: string | null;
  /** The name that was sent; it stays when the row moves to an account that was connected again. */
  name: string;
  madeAt: string | null;
  /** What the last `wait` named; the caller empties it when a request goes out. */
  nextAt?: string | null;
}

export interface TargetEntry {
  id: string;
  name: string;
}

/** A list that was read to its last page. A list that broke off is not one: give `null`. */
export interface CompleteList {
  readAt: string;
  entries: readonly TargetEntry[];
}

/** What the last `createConversion` of the row answered; `null`: not known, which counts as lost. */
export type MadeAnswer =
  | { kind: 'ok'; value: { id: string } }
  | { kind: 'error'; error: WireError }
  | { kind: 'not_sent'; retryAfterMs?: number | null }
  | { kind: 'lost' };

export interface TargetStepInput {
  platform: ResultPlatform;
  kind: TargetKind;
  /** The account is the customer's own and connected, not managed by us. */
  connected: boolean;
  /** Our exact name for a first row: `targetName`. Once there is a row, its own name is looked for and sent. */
  name: string;
  row: TargetRow | null;
  /**
   * The last complete list, or none. After a request that was lost or refused it must be one read after that
   * request: an older one says nothing about what the request made or what stood in its way.
   */
  list: CompleteList | null;
  made: MadeAnswer | null;
  /** Staff decided (also for `new`). The caller clears it when it sets the row to `choose` again. */
  chosenAt: string | null;
  /** When the first complete list without our name was read. */
  missingSince: string | null;
  /** An answer for this very name was lost before (the row was made a second time). */
  lostBefore?: boolean;
  now: string;
}

/** `{ id: 'new' }` is "make ours". */
export interface TargetChoice {
  id: string;
  name?: string;
}

/** `missingSince` is what the row holds afterwards. */
export type TargetStep = { missingSince: string | null } & (
  | { do: 'list' }
  /** `lostBefore`: this repeats a request whose answer was lost; keep it on the row and give it back. */
  | { do: 'make'; lostBefore: boolean }
  | { do: 'wait'; until: string }
  | { do: 'take'; id: string }
  | { do: 'choose'; choices: TargetChoice[] }
  | { do: 'next_number' }
);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Two complete lists without our name lie at least this far apart before the request is made again. */
const BETWEEN_LISTS = MINUTE;
const MOST_CHOICES = 50;
/** Numbers 1 to 4: the next number is tried at most 3 times. */
const LAST_NUMBER = 4;
const NEW = 'new';

const iso = (ms: number): string => new Date(ms).toISOString();
const after = (now: string, ms: number): string => iso(Date.parse(now) + ms);

/** A wait the platform or the gate asked for, at least a minute. */
function asked(retryAfterMs: number | null | undefined): number {
  return Math.max(retryAfterMs ?? HOUR, MINUTE);
}

function choose(list: CompleteList): TargetStep {
  const own = list.entries
    .filter((entry) => entry.id !== NEW)
    .slice(0, MOST_CHOICES)
    .map(({ id, name }) => ({ id, name }));
  return { do: 'choose', choices: [...own, { id: NEW }], missingSince: null };
}

export function nextTargetStep(input: TargetStepInput): TargetStep {
  const { row, list, made, now } = input;
  const keep = input.missingSince;
  if (row?.state === 'gone') return { do: 'next_number', missingSince: null };
  if (row?.state === 'ready' && row.platformId !== null) {
    return { do: 'take', id: row.platformId, missingSince: null };
  }
  const making = row?.state === 'making';
  if (making && made?.kind === 'ok' && made.value.id !== '') {
    return { do: 'take', id: made.value.id, missingSince: null };
  }
  if (list === null) return { do: 'list', missingSince: keep };

  // Ours by its exact name. Were there two, the same one is taken whatever the order of the list.
  // The row's name is what went out: the name of today differs after the account was connected again.
  const name = row?.name ?? input.name;
  const [ours] = list.entries
    .filter((entry) => entry.name === name)
    .map((entry) => entry.id)
    .sort();
  if (ours !== undefined) return { do: 'take', id: ours, missingSince: null };

  // A connected Google account: that target steers the customer's own bidding, and the list does not show all.
  const staffFirst = input.connected && input.platform === 'google' && input.kind === 'qualified';
  if ((staffFirst || row?.state === 'choose') && input.chosenAt === null) return choose(list);

  if (!making) return { do: 'make', lostBefore: false, missingSince: null };

  // The platform holds nothing of this request: once the wait is over, it is simply made again.
  const again = (wait: number): TargetStep => {
    const until = row.nextAt ?? after(now, wait);
    if (Date.parse(until) > Date.parse(now)) return { do: 'wait', until, missingSince: keep };
    return { do: 'make', lostBefore: input.lostBefore ?? false, missingSince: null };
  };
  if (made?.kind === 'not_sent') {
    return again(made.retryAfterMs ? asked(made.retryAfterMs) : 0);
  }
  if (made?.kind === 'error' && made.error.outcome === 'not_applied') {
    const { class: cause, retryAfterMs } = made.error;
    // TikTok names no code for a name that exists; its wire reads it as `invalid`, and a name is all we send there.
    if (cause === 'conflict' || (cause === 'invalid' && input.platform === 'tiktok')) {
      // A name that is taken after our own answer was lost may well be ours: no second one beside it.
      const mayTryNext = list.entries.length === 0 && !input.lostBefore && row.number < LAST_NUMBER;
      return mayTryNext ? { do: 'next_number', missingSince: null } : choose(list);
    }
    const soon = cause === 'rate' || cause === 'quota' || cause === 'transient';
    return again(soon ? asked(retryAfterMs) : DAY);
  }

  // The answer was lost, or the run was killed: the list is read until the name is there.
  const since = input.missingSince ?? list.readAt;
  if (Date.parse(list.readAt) - Date.parse(since) >= BETWEEN_LISTS) {
    return { do: 'make', lostBefore: true, missingSince: null };
  }
  return { do: 'wait', until: after(since, BETWEEN_LISTS), missingSince: since };
}

export interface TieRow {
  state: 'tying' | 'tied' | 'refused';
  attempt: number;
  nextAt: string | null;
}

export interface TieStepInput {
  platform: ResultPlatform;
  /** Our id of the ad group of the origin. */
  adGroupId: string | null;
  /** The platform named an ad group that is not among our objects yet. */
  adGroupUnknown: boolean;
  originAt: string;
  /** The row of this target and ad group. */
  row: TieRow | null;
  now: string;
}

/** `go`: the result may leave; `tie`: send the tie first; `waits`: nothing before that instant. */
export type TieStep = { go: true } | { tie: true } | { waits: string };

/** How long an ad group may stay unknown before the result goes untied. */
const UNKNOWN_AD_GROUP = 7 * DAY;

export function nextTie(input: TieStepInput): TieStep {
  const { row, now } = input;
  if (input.platform !== 'linkedin') return { go: true };
  if (input.adGroupUnknown) {
    const young = Date.parse(now) - Date.parse(input.originAt) < UNKNOWN_AD_GROUP;
    return young ? { waits: after(now, HOUR) } : { go: true };
  }
  if (input.adGroupId === null) return { go: true };
  if (row === null) return { tie: true };
  if (row.state === 'tied') return { go: true };
  if (row.nextAt === null || Date.parse(row.nextAt) <= Date.parse(now)) return { tie: true };
  return { waits: row.nextAt };
}

export type TieOutcome =
  | { kind: 'ok' }
  | { kind: 'error'; error: WireError }
  | { kind: 'not_sent'; retryAfterMs?: number | null }
  | { kind: 'lost' };

export interface TieResult {
  state: TieRow['state'];
  nextAt: string | null;
  alarm: 'results_target' | null;
}

/** After the 1st, 2nd, 3rd and every later attempt whose end is not known. */
const TIE_AGAIN = [5 * MINUTE, HOUR, 6 * HOUR];

const REFUSALS: readonly WireError['class'][] = ['invalid', 'notFound', 'permission', 'conflict'];

/**
 * What the row holds after a tie. The row is `tying` while the request is out, so a request that did not go out, or
 * was held back by a rate, leaves it `tying`. `attempt` counts this send.
 */
export function tieAfter(outcome: TieOutcome, attempt: number, now: string): TieResult {
  if (outcome.kind === 'ok') return { state: 'tied', nextAt: null, alarm: null };
  if (outcome.kind === 'not_sent') {
    return { state: 'tying', nextAt: after(now, asked(outcome.retryAfterMs)), alarm: null };
  }
  if (outcome.kind === 'error') {
    const { class: cause, outcome: did, retryAfterMs } = outcome.error;
    if (cause === 'rate' || cause === 'quota') {
      return { state: 'tying', nextAt: after(now, asked(retryAfterMs)), alarm: null };
    }
    if (did === 'not_applied' && REFUSALS.includes(cause)) {
      return { state: 'refused', nextAt: after(now, DAY), alarm: 'results_target' };
    }
  }
  return { state: 'tying', nextAt: after(now, TIE_AGAIN[attempt - 1] ?? DAY), alarm: null };
}

export type MayMake =
  | { may: true }
  | { may: false; stopped: false; waits: string }
  | { may: false; stopped: true; alarm: 'results_target' };

const MOST_TARGETS = 20;

/** The second net. `made`: when each target of this account and kind was made. */
export function mayMakeTarget(made: readonly string[], now: string): MayMake {
  if (made.length >= MOST_TARGETS) return { may: false, stopped: true, alarm: 'results_target' };
  const last = Math.max(...made.map((at) => Date.parse(at)));
  if (Date.parse(now) - last < DAY) return { may: false, stopped: false, waits: iso(last + DAY) };
  return { may: true };
}

/** The id a target is claimed under: accounts can share one at Meta and TikTok. */
export function routeIdOf(
  platform: ResultPlatform,
  accountExternalId: string,
  targetId: string,
): string {
  return targetKind(platform, 'won') === 'both' ? targetId : `${accountExternalId}/${targetId}`;
}
