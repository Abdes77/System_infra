// What an answer of our manager's door means (autobuild/specs/TADM/SPEC.md Q41.1223, Q41.1241,
// Q41.1251): for the making of an account, a transfer and a closing one table each, one line for each
// case. Pure.
//
// Only what is certain leaves the doubt. A wire that does not say `not_applied`, an answer that was
// lost, and every class, reason or kind that has no line may have happened: such an account is looked
// for, such a transfer is never sent again, and such a closing is read. Neither the platform's message
// nor the text of a loss or a refusal is ever read: only classes and codes decide.
import type { SendAnswer } from '../transport/index.ts';
import type { WireError, WireErrorClass } from '../transport/wire-types.ts';
import { DAY_MS, HOUR_MS } from './look-times.ts';
import type { RequestReason } from './reasons.ts';
import type { ManagedPlatform } from './rules.ts';
import type { ListedTaskCode } from './tasks.ts';

export type NotSentReason = Extract<SendAnswer, { kind: 'not_sent' }>['reason'];

/** What a call through our manager's door answers. */
export type ManagerAnswer<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'error'; error: WireError }
  /** Nothing was sent. */
  | { kind: 'not_sent'; reason: NotSentReason; retryAfterMs: number | null }
  /** It may have arrived. */
  | { kind: 'lost'; code: string }
  /** The wire refused to build the request, so nothing was sent. */
  | { kind: 'refused'; why: string };
type Failed = Exclude<ManagerAnswer<never>, { kind: 'ok' }>;

interface AfterCreate {
  to: 'ready' | 'waiting' | 'unknown' | 'refused';
  /** With `waiting`, and only with it. */
  reason: RequestReason | null;
  task: ListedTaskCode | null;
  /** Until the next try or look. Null: a person ends it, or the times of `nextLookAt` count. */
  waitMs: number | null;
  /** The account may exist: it is looked for by its marker before anything is sent again. */
  readBack: boolean;
  /** No account exists, and the request ends: its place may be given back. */
  freeSlot: boolean;
}
interface AfterTransfer {
  /** `ready`: the same row is claimed again. `failed`: by the platform's answer (`failed_how`). */
  to: 'ready' | 'failed' | 'unknown';
  task: ListedTaskCode | null;
  /** Set with `ready`, and only with it. */
  waitMs: number | null;
}
interface AfterClose {
  /** `read`: `getAccount` tells; an account that is still usable is tried again the next day. */
  to: 'again' | 'read' | 'by_hand';
  waitMs: number | null;
}

interface AnswerTable<Line> {
  /** `lost`, an outcome that is not certain, and whatever has no line. */
  doubt: Line;
  /** Its wait is the one of the reason. */
  notSent: Line;
  refused: Line;
  /** For an error with the outcome `not_applied`. Null: in doubt all the same. */
  classes: Readonly<Record<WireErrorClass, Line | null>>;
  /** Codes that say more than their class; never where the class is in doubt. */
  codes: readonly { code: string; platform?: ManagedPlatform; line: Line }[];
}

const MINUTE_MS = 60_000;
/** After `rate` and `transient`, when the platform names no time. */
const SOON_MS = 5 * MINUTE_MS;

/** How long nothing is sent when the door names no time. A new reason must get its line here. */
export const NOT_SENT_WAIT: Readonly<Record<NotSentReason, number>> = {
  paced: MINUTE_MS,
  platform_stopped: SOON_MS,
  // A person has to change something first.
  not_available: HOUR_MS,
  feature_off: HOUR_MS,
  no_account: HOUR_MS,
  wrong_account: HOUR_MS,
  sign_in_again: HOUR_MS,
};

const created = (to: AfterCreate['to'], more: Partial<AfterCreate> = {}): AfterCreate => ({
  to,
  reason: null,
  task: null,
  waitMs: null,
  readBack: false,
  freeSlot: false,
  ...more,
});
const LIMIT = created('waiting', { reason: 'quota', task: 'open_by_hand', waitMs: DAY_MS });
const MANAGER = created('waiting', { reason: 'manager', task: 'manager_access' });
const UNSUPPORTED = created('refused', { task: 'platform_not_possible', freeSlot: true });

/** Q41.1223, the last paragraph. */
export const CREATE_ANSWERS: AnswerTable<AfterCreate> = {
  doubt: created('unknown', { readBack: true }),
  notSent: created('ready', { waitMs: HOUR_MS }),
  refused: UNSUPPORTED,
  classes: {
    quota: LIMIT,
    permission: MANAGER,
    auth: MANAGER,
    policy: created('refused', { task: 'refused', freeSlot: true }),
    rate: created('ready', { waitMs: SOON_MS }),
    transient: created('ready', { waitMs: SOON_MS }),
    billing: created('waiting', { reason: 'billing', task: 'attach_billing' }),
    invalid: created('waiting', { reason: 'mistake', task: 'our_mistake' }),
    // It exists already, perhaps ours: read back at once.
    conflict: created('unknown', { readBack: true, waitMs: 0 }),
    // The spec gives it no line.
    notFound: null,
    unknown: null,
  },
  codes: [
    { code: 'account_limit', platform: 'meta', line: LIMIT },
    { code: 'not_supported', line: UNSUPPORTED },
  ],
};

const FAILED: AfterTransfer = { to: 'failed', task: null, waitMs: null };
const PORTFOLIO: AfterTransfer = { to: 'failed', task: 'portfolio', waitMs: null };
const PAY_LATER: AfterTransfer = { to: 'ready', task: null, waitMs: SOON_MS };

/** Q41.1241; `billing` also Q41.1244. */
export const TRANSFER_ANSWERS: AnswerTable<AfterTransfer> = {
  doubt: { to: 'unknown', task: null, waitMs: null },
  notSent: PAY_LATER,
  refused: FAILED,
  classes: {
    rate: PAY_LATER,
    transient: PAY_LATER,
    // Our own Business Center has too little.
    billing: { to: 'ready', task: 'center_empty', waitMs: HOUR_MS },
    auth: FAILED,
    permission: FAILED,
    quota: FAILED,
    policy: FAILED,
    invalid: FAILED,
    notFound: FAILED,
    // "It exists already" can be this very transfer.
    conflict: null,
    unknown: null,
  },
  codes: [
    // Of `readBalance`: the money is not the account's own.
    { code: 'shared_portfolio', line: PORTFOLIO },
    { code: 'payment_portfolio', line: PORTFOLIO },
  ],
};

const NEXT_DAY: AfterClose = { to: 'again', waitMs: DAY_MS };
const CLOSE_LATER: AfterClose = { to: 'again', waitMs: SOON_MS };
const BY_HAND: AfterClose = { to: 'by_hand', waitMs: null };

/** Q41.1251. That ten days of trying end in `by_hand` too is the caller's to count. */
export const CLOSE_ANSWERS: AnswerTable<AfterClose> = {
  doubt: { to: 'read', waitMs: 0 },
  notSent: CLOSE_LATER,
  refused: BY_HAND,
  classes: {
    rate: CLOSE_LATER,
    transient: CLOSE_LATER,
    auth: NEXT_DAY,
    permission: NEXT_DAY,
    quota: NEXT_DAY,
    policy: NEXT_DAY,
    billing: NEXT_DAY,
    invalid: NEXT_DAY,
    // It may be closed already.
    notFound: null,
    conflict: null,
    unknown: null,
  },
  codes: [
    // TikTok names what is missing: a bill, a transfer, a delivery of the last three days.
    { code: 'close_refused', line: NEXT_DAY },
    // The platform's interface cannot close an account at all.
    { code: 'not_supported', line: BY_HAND },
  ],
};

/** The time the answer names, at most a day: a broken header must not stop an account for years. */
function waitOf(named: number | null, otherwise: number | null): number | null {
  const isTime = Number.isSafeInteger(named) && (named as number) > 0;
  return isTime ? Math.min(named as number, DAY_MS) : otherwise;
}

function errorLine<Line extends { to: string; waitMs: number | null }>(
  table: AnswerTable<Line>,
  error: WireError,
  platform: ManagedPlatform | null,
): Line {
  const { class: kind, code, outcome, retryAfterMs } = error;
  const byClass = Object.hasOwn(table.classes, kind) ? table.classes[kind] : null;
  if (outcome !== 'not_applied' || byClass === null) return { ...table.doubt };
  if (byClass.to === table.doubt.to) return { ...byClass };
  const byCode = table.codes.find(
    (row) => row.code === code && (row.platform === undefined || row.platform === platform),
  );
  if (byCode !== undefined) return { ...byCode.line };
  if (kind !== 'rate' && kind !== 'transient') return { ...byClass };
  return { ...byClass, waitMs: waitOf(retryAfterMs, byClass.waitMs) };
}

function lineOf<Line extends { to: string; waitMs: number | null }>(
  table: AnswerTable<Line>,
  answer: Failed,
  platform: ManagedPlatform | null = null,
): Line {
  switch (answer.kind) {
    case 'error':
      return errorLine(table, answer.error, platform);
    case 'refused':
      return { ...table.refused };
    case 'not_sent': {
      const { reason, retryAfterMs } = answer;
      if (!Object.hasOwn(NOT_SENT_WAIT, reason)) return { ...table.doubt };
      return { ...table.notSent, waitMs: waitOf(retryAfterMs, NOT_SENT_WAIT[reason]) };
    }
    // `lost`, and any kind that is added later.
    default:
      return { ...table.doubt };
  }
}

/** What a request for an account becomes after `createAccount` did not answer an account. */
export const afterCreate = (platform: ManagedPlatform, answer: Failed): AfterCreate =>
  lineOf(CREATE_ANSWERS, answer, platform);

/**
 * What a transfer becomes after `moveBalance`. Of a `readBalance` that goes before it only a payment
 * portfolio is asked here: any other error of a read is read again and says nothing about a transfer.
 * The direction is not known here: `center_empty` is meant for money in, never for money back.
 */
export const afterTransfer = (answer: Failed): AfterTransfer => lineOf(TRANSFER_ANSWERS, answer);

/** What is done next after `closeAccount` did not say that the account is closed. */
export const afterClose = (answer: Failed): AfterClose => lineOf(CLOSE_ANSWERS, answer);
