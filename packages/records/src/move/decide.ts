// What a move decides without a database (docs/design/part-33.md 2.7, 2.10 to 2.13): whether a
// request is new, whether a type is flagged, whether the mover has work, when the window may open
// and when it is stale. The jobs read, ask these functions and write.
import {
  moveLimits,
  TYPE_MOVE_CLEAN_AFTER_DAYS,
  TYPE_MOVE_SETTLE_MS,
  TYPE_MOVE_STALE_MS,
  TYPE_MOVE_UNFIT_RETRY_MS,
} from './constants.ts';
import { CHECKED, type MoveProgress } from './progress.ts';

export type PlacementState =
  | 'flagged'
  | 'planned'
  | 'created'
  | 'copying'
  | 'ready'
  | 'switching'
  | 'moved'
  | 'failed'
  | 'cancelled'
  | 'reverting'
  | 'reverted';

export type ColumnState = 'requested' | 'added' | 'filling' | 'live';

/** True when `at` is set and later than `answered`, or nothing has been answered yet. */
export function isNewRequest(
  at: Date | null | undefined,
  answered: Date | string | null | undefined,
): boolean {
  if (!at) return false;
  return answered === null || answered === undefined || at.getTime() > new Date(answered).getTime();
}

/** The staff requests of a type by their times on the platform row, as one reading gives them. */
export interface StaffRequests {
  requestedAt?: Date | null;
  confirmedAt?: Date | null;
  cancelRequestedAt?: Date | null;
  retryRequestedAt?: Date | null;
}

const EPOCH = new Date(0);

/**
 * `progress.answered` of a type whose requests up to now count as answered, the epoch for one that was
 * never made. Requests are compared with requests alone, all times of one clock: the platform row
 * keeps the old ones, and the clock of a tenant's database may be ahead of it.
 */
export function answersOf(requests: StaffRequests): Required<MoveProgress['answered']> {
  const time = (at: Date | null | undefined) => (at ?? EPOCH).toISOString();
  return {
    requestedAt: time(requests.requestedAt),
    confirmedAt: time(requests.confirmedAt),
    cancelAt: time(requests.cancelRequestedAt),
    retryAt: time(requests.retryRequestedAt),
  };
}

export interface FlagInput {
  /** The tenant's records are in the split layout. */
  split: boolean;
  /** The published configuration has the type. */
  known: boolean;
  /** The type's storage is `json`. */
  jsonType: boolean;
  liveCount: number;
  requestedAt: Date | null | undefined;
  cancelRequestedAt: Date | null | undefined;
  /**
   * When the last request or move of the type was closed: `progress.withdrawn`, and for a
   * `cancelled` or `reverted` placement the time it was answered. Absent for any other type.
   */
  withdrawn: { at: Date | string } | null | undefined;
  /** The type's generated table exists already. */
  hasTable: boolean;
  /** Generated tables in the database. */
  tables: number;
  /** The most generated tables the database may hold. */
  cap: number;
}

export type FlagDecision =
  | { do: 'nothing' }
  | { do: 'plan' }
  | { do: 'wait'; code: 'table_cap' }
  | { do: 'withdraw'; code: 'unknown_type' | 'too_small' | null };

/** What to do with a type that is not on its way. The order of the rules matters. */
export function flagDecision(input: FlagInput): FlagDecision {
  const { requestedAt, cancelRequestedAt, withdrawn } = input;
  const asked = isNewRequest(requestedAt, withdrawn?.at);
  // Taken back before anyone looked at it: answered even where nothing can move, so that the
  // row does not stay `requested` for ever.
  if (asked && cancelRequestedAt && requestedAt && cancelRequestedAt >= requestedAt) {
    return { do: 'withdraw', code: null };
  }
  if (!input.split) return { do: 'nothing' };
  const movable = input.known && input.jsonType;
  const limits = moveLimits();
  if (asked) {
    if (!movable) return { do: 'withdraw', code: 'unknown_type' };
    if (input.liveCount < limits.staffMin) return { do: 'withdraw', code: 'too_small' };
  } else if (withdrawn || cancelRequestedAt || !movable || input.liveCount < limits.flagAt) {
    return { do: 'nothing' };
  }
  if (!input.hasTable && input.tables >= input.cap) return { do: 'wait', code: 'table_cap' };
  return { do: 'plan' };
}

/** `from <= hour < to` in UTC hours, across midnight when `from > to`, never when equal. */
export function inQuietHours(hour: number, from: number, to: number): boolean {
  if (from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

export interface WindowInput {
  readyAt: Date | null | undefined;
  confirmedAt: Date | null | undefined;
  /** `progress.answered.confirmedAt`. */
  answeredConfirmedAt?: Date | string | null;
  autoSwitch: boolean;
  /** The UTC hour now. */
  hour: number;
  quietFrom: number;
  quietTo: number;
}

/**
 * A new confirmation, or the automatic switch in the quiet hours. A confirmation is new when it is
 * later than the last one answered; only a type without one is compared with `readyAt`, a time of
 * another clock.
 */
export function mayOpenWindow(input: WindowInput): boolean {
  const { readyAt, confirmedAt, answeredConfirmedAt } = input;
  const since = answeredConfirmedAt ?? readyAt;
  if (since && isNewRequest(confirmedAt, since)) return true;
  return input.autoSwitch && inQuietHours(input.hour, input.quietFrom, input.quietTo);
}

/** True for a `switching` older than `TYPE_MOVE_STALE_MS`. */
export function windowIsStale(startedAt: Date, now: Date): boolean {
  return now.getTime() - startedAt.getTime() > TYPE_MOVE_STALE_MS;
}

export interface WorkPlacement {
  state: PlacementState;
  progress: MoveProgress;
  readyAt?: Date | null;
  switchStartedAt?: Date | null;
  movedAt?: Date | null;
  cleanedAt?: Date | null;
}

export interface WorkColumn {
  fieldId: string;
  state: ColumnState;
  /** When the column row last changed. */
  updatedAt: Date;
}

export interface WorkRequests {
  confirmedAt?: Date | null;
  cancelRequestedAt?: Date | null;
  retryRequestedAt?: Date | null;
}

export interface WorkSettings {
  autoSwitch: boolean;
  quietFrom: number;
  quietTo: number;
}

export interface Work {
  work: boolean;
  /** The work need not start at once; absent: at once. */
  waitMs?: number;
}

/** How long a cleaning that a missing record stopped waits for the next look. */
const CLEAN_RETRY_MS = 86_400_000;
/** How often a type is caught up while it waits: `ready` for its window, checked for the vacuum. */
const CATCH_UP_MS = 600_000;
const DAY_MS = 86_400_000;
const CANCELLABLE: ReadonlySet<PlacementState> = new Set<PlacementState>([
  'planned',
  'created',
  'copying',
  'ready',
  'failed',
]);

const NOW: Work = { work: true };
const NONE: Work = { work: false };

/** The columns and the cleaning of a `moved` type: at once when anything is, else the soonest. */
function movedWork(placement: WorkPlacement, columns: readonly WorkColumn[], now: Date): Work {
  const { progress, movedAt, cleanedAt } = placement;
  const waits: number[] = [];
  const settleLeft = (column: WorkColumn) =>
    Math.max(0, column.updatedAt.getTime() + TYPE_MOVE_SETTLE_MS - now.getTime());
  for (const column of columns) {
    if (column.state === 'added') waits.push(0);
    if (column.state !== 'filling') continue;
    const unfit = progress.unfit?.[column.fieldId];
    if (unfit) {
      // Tried again once a day, never in a loop.
      if (now.getTime() - Date.parse(unfit.at) >= TYPE_MOVE_UNFIT_RETRY_MS) waits.push(0);
      continue;
    }
    // A backfill with a cursor goes on at once; without one the column only settles.
    waits.push(progress.fillCursor === undefined ? settleLeft(column) : 0);
  }
  for (const fieldId of progress.strip ?? []) {
    const column = columns.find((c) => c.fieldId === fieldId);
    waits.push(column ? settleLeft(column) : 0);
  }
  const cleanAfter = TYPE_MOVE_CLEAN_AFTER_DAYS * DAY_MS;
  const { cleanStoppedAt } = progress;
  const cleans =
    cleanStoppedAt === undefined || now.getTime() - Date.parse(cleanStoppedAt) >= CLEAN_RETRY_MS;
  if (!cleanedAt && movedAt && now.getTime() - movedAt.getTime() > cleanAfter && cleans) {
    waits.push(0);
  }
  if (waits.length === 0) return NONE;
  const waitMs = Math.min(...waits);
  return waitMs > 0 ? { work: true, waitMs } : NOW;
}

/** Whether the mover has something to do for a placement, and whether it may wait. */
export function hasWork(
  placement: WorkPlacement,
  columns: readonly WorkColumn[],
  requests: WorkRequests,
  settings: WorkSettings,
  now: Date,
): Work {
  const { state, progress } = placement;
  if (
    CANCELLABLE.has(state) &&
    isNewRequest(requests.cancelRequestedAt, progress.answered.cancelAt)
  ) {
    return NOW;
  }
  switch (state) {
    case 'created':
      return NOW;
    case 'copying':
      // Checked whole: what is left is the vacuum of the table, which the hourly phase does.
      return progress.stage === CHECKED && progress.vacuumAskedAt !== undefined
        ? { work: true, waitMs: CATCH_UP_MS }
        : NOW;
    case 'ready': {
      const open = mayOpenWindow({
        ...settings,
        readyAt: placement.readyAt,
        confirmedAt: requests.confirmedAt,
        answeredConfirmedAt: progress.answered.confirmedAt,
        hour: now.getUTCHours(),
      });
      return open ? NOW : { work: true, waitMs: CATCH_UP_MS };
    }
    case 'switching': {
      const started = placement.switchStartedAt;
      return !started || windowIsStale(started, now) ? NOW : NONE;
    }
    case 'failed':
      return isNewRequest(requests.retryRequestedAt, progress.answered.retryAt) ? NOW : NONE;
    case 'cancelled':
      return progress.emptying ? NOW : NONE;
    case 'moved':
      return movedWork(placement, columns, now);
    // `flagged` and `planned` wait for the watch and the generated phase; a move back is the
    // operator's.
    case 'flagged':
    case 'planned':
    case 'reverting':
    case 'reverted':
      return NONE;
  }
}
