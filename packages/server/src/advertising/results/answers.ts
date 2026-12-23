/**
 * What an answer to a send means for each row of the batch (Q41.1716, Q41.1713, Q41.1717). Pure; the
 * caller stores the answer. Three questions in order: whose entry is whose, may the doubt be
 * cleared, and only then what the class of the error asks for. A row "in question" (it may already
 * have been taken) is never `ready`, `refused` or `skipped`.
 */
import { doubtUntil, nextLook } from './rules.ts';
import type { ResultPlatform, SendResultsOutput, WireError, WireErrorClass } from './wire-shape.ts';

export type SendOutcome =
  | { kind: 'ok'; value: SendResultsOutput }
  | { kind: 'error'; error: WireError }
  | { kind: 'not_sent'; reason: string; retryAfterMs: number | null }
  | { kind: 'lost'; code: string }
  | { kind: 'build_threw' };

/** `attempt` as in `doubtUntil`: counted claims, never doubts alone; `looks`: waits that did not count. */
export interface SentRow {
  key: string;
  attempt: number;
  looks: number;
  maybeTakenBefore: string | null;
  repeatAllowed: boolean;
  batchSize: number | null;
}

export interface RowAnswer {
  key: string;
  state: 'sent' | 'ready' | 'doubt' | 'unsure' | 'refused' | 'skipped' | 'waiting';
  reason: string | null;
  readyAt: string | null;
  counted: boolean;
  looks: number;
  takenCleared: boolean;
  batchSize: number | null;
  error: { class: string; code: string; field: string | null } | null;
}

export interface BatchAnswer {
  rows: RowAnswer[];
  askTarget: boolean;
  noteRateMs: number | null;
  alarms: string[];
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The longest wait taken from a platform, whose header can name years. */
const MAX_WAIT = 24 * HOUR;
const MAX_ATTEMPTS = 8;

/** The codes with which each wire refuses a result itself, before anything is sent. */
const REFUSED_BY_THE_WIRE: Readonly<Record<ResultPlatform, readonly string[]>> = {
  google: [
    'not_supported',
    'key_too_long',
    'in_future',
    'too_old',
    'currency_not_valid',
    'click_id_too_long',
    'no_match_key',
  ],
  meta: [
    'bad_result',
    'bad_kind',
    'no_consent',
    'bad_time',
    'too_old',
    'in_future',
    'not_supported',
    'bad_lead_id',
    'bad_value',
    'bad_currency',
    'no_identifier',
  ],
  microsoft: [
    'bad_time',
    'too_old',
    'in_future',
    'bad_value',
    'currency_mismatch',
    'no_consent',
    'not_supported',
    'no_match_key',
  ],
  tiktok: [
    'kind_not_supported',
    'no_match_key',
    'id_invalid',
    'day_invalid',
    'in_future',
    'too_old',
    'amount_invalid',
  ],
  linkedin: ['not_supported', 'too_old', 'in_future', 'bad_identifier', 'no_identifier'],
};

/** Refusals that skip a result instead of refusing it, with the reason kept. */
const SKIPPED: ReadonlyMap<string, string> = new Map([
  ['too_old', 'too_old'],
  ['in_future', 'in_future'],
  ['no_match_key', 'no_id'],
  ['no_identifier', 'no_id'],
]);

/** Codes for a target that is too new, with the wait. Never a rate to note. */
const TOO_NEW: Readonly<Partial<Record<ResultPlatform, ReadonlyMap<string, number>>>> = {
  google: new Map([['CONVERSION_ACTION_TOO_RECENTLY_CREATED', 6 * HOUR]]),
  microsoft: new Map([['5615', 2 * HOUR]]),
};

/**
 * Certain refusals the platform itself says may be sent again unchanged, whatever their class: read
 * as a platform that is down. Google's 409 `ABORTED` is class `conflict` like a real one.
 */
const SEND_AGAIN: Readonly<Partial<Record<ResultPlatform, readonly string[]>>> = {
  google: ['ABORTED'],
};

/** Codes by which a platform may mean that the target is gone. */
const TARGET_CODES: Readonly<Partial<Record<ResultPlatform, readonly string[]>>> = {
  microsoft: ['5314', '5606'],
};

/** Entries the wire did not look at because of another one. */
const NOT_LOOKED_AT: readonly string[] = ['not_processed', 'batch_rejected'];

/** Classes that, as an error of the request, say one of the results is wrong. */
const HALVED: readonly WireErrorClass[] = ['invalid', 'policy', 'conflict'];

/** `not_sent` reasons with an end of their own; any other is looked at again in an hour. */
const NOT_SENT: Readonly<Record<string, 'pace' | 'account' | 'moved'>> = {
  paced: 'pace',
  rate: 'pace',
  quota: 'pace',
  sign_in_again: 'account',
  no_account: 'moved',
  wrong_account: 'moved',
};

/** What the table says for a row before asking whether it is in question. */
interface Verdict {
  state: 'ready' | 'doubt' | 'refused' | 'skipped' | 'waiting';
  reason: string | null;
  readyAt: string | null;
  counted: boolean;
  /** Raise `looks`: a wait that did not count, or a wait for the account. */
  look?: boolean;
  /** The number of rows the next claim may take; undefined keeps the row's. */
  batchSize?: number;
}

interface Batch {
  platform: ResultPlatform;
  now: string;
  targetThere: boolean | undefined;
  askTarget: boolean;
  noteRateMs: number | null;
  alarms: Set<string>;
}

const later = (now: string, ms: number): string => new Date(Date.parse(now) + ms).toISOString();

/** A wait that was named, as far as it counts: from a minute to a day. */
const countedWait = (ms: number | null): number => Math.min(Math.max(ms ?? 0, MINUTE), MAX_WAIT);

const verdict = (
  state: Verdict['state'],
  readyAt: string | null,
  counted: boolean,
  reason: string | null = null,
): Verdict => ({ state, readyAt, counted, reason });

/** Turns a verdict into the row's answer: the doubt first, then the eight attempts. */
function settle(
  batch: Batch,
  row: SentRow,
  said: Verdict,
  certain: boolean,
  cause: 'lost_answer' | 'unknown_answer',
  error: WireError | null,
): RowAnswer {
  const inQuestion = row.maybeTakenBefore !== null || !certain;
  let { state, reason, readyAt }: Pick<RowAnswer, 'state' | 'reason' | 'readyAt'> = said;
  if (!certain && !row.repeatAllowed) {
    [state, reason, readyAt] = ['unsure', said.state === 'refused' ? said.reason : cause, null];
  } else if (inQuestion) {
    if (state === 'ready') state = 'doubt';
    if (state === 'refused' || state === 'skipped') [state, readyAt] = ['unsure', null];
  }
  const open = state === 'ready' || state === 'doubt' || state === 'waiting';
  if (open && said.counted && row.attempt >= MAX_ATTEMPTS) {
    batch.alarms.add('gave_up');
    [state, reason, readyAt] = inQuestion
      ? ['unsure', 'attempts', null]
      : ['refused', 'gave_up', null];
  }
  const stillOpen = state === 'ready' || state === 'doubt' || state === 'waiting';
  return {
    key: row.key,
    state,
    reason,
    readyAt,
    counted: said.counted,
    looks: said.look ? row.looks + 1 : row.looks,
    takenCleared: certain && row.maybeTakenBefore === null,
    batchSize: stillOpen ? (said.batchSize ?? row.batchSize) : null,
    error: error && { class: error.class, code: error.code, field: error.field },
  };
}

const sent = (row: SentRow): RowAnswer => ({
  key: row.key,
  state: 'sent',
  reason: null,
  readyAt: null,
  counted: true,
  looks: row.looks,
  takenCleared: false,
  batchSize: null,
  error: null,
});

/** No answer, or one that cannot be trusted: the platform may have taken everything. */
function inDoubt(batch: Batch, row: SentRow, cause: 'lost_answer' | 'unknown_answer'): RowAnswer {
  const said = verdict('doubt', doubtUntil(row.attempt, batch.now), true);
  return settle(batch, row, said, false, cause, null);
}

/** Nothing left the building. */
function notSent(
  batch: Batch,
  row: SentRow,
  outcome: Extract<SendOutcome, { kind: 'not_sent' }>,
): RowAnswer {
  const { now } = batch;
  const inAnHour = later(now, HOUR);
  let said: Verdict;
  switch (Object.hasOwn(NOT_SENT, outcome.reason) ? NOT_SENT[outcome.reason] : undefined) {
    case 'pace':
      // Our own pacing: nothing new to note.
      said = verdict('ready', later(now, countedWait(outcome.retryAfterMs)), false);
      break;
    case 'account':
      said = {
        ...verdict('waiting', nextLook('account', row.looks, now), false, 'account'),
        look: true,
      };
      break;
    case 'moved':
      batch.alarms.add('account_moved');
      said = verdict('skipped', null, false, 'account_moved');
      break;
    default:
      said = verdict('ready', inAnHour, false);
  }
  return settle(batch, row, said, true, 'unknown_answer', null);
}

/** The request could not be built: one of the rows is wrong, or we are. */
function buildThrew(batch: Batch, row: SentRow, size: number): RowAnswer {
  let said: Verdict;
  if (size > 1) {
    said = { ...verdict('ready', batch.now, false), batchSize: Math.floor(size / 2) };
  } else {
    batch.alarms.add('our_mistake');
    said = verdict('refused', null, false, 'build_threw');
  }
  return settle(batch, row, said, true, 'unknown_answer', null);
}

/**
 * One row with an error of the platform. `request`: the error is one of the whole request. `size`:
 * how many rows were really sent. `targetMayBeGone`: see `readAnswer`.
 */
function platformError(
  batch: Batch,
  row: SentRow,
  error: WireError,
  request: boolean,
  size: number,
  targetMayBeGone: boolean,
): RowAnswer {
  const { platform, now } = batch;
  const certain = error.outcome === 'not_applied';
  const done = (said: Verdict) => settle(batch, row, said, certain, 'unknown_answer', error);
  const doubt = () => verdict('doubt', doubtUntil(row.attempt, now), true);
  const downForNow = (): Verdict => ({
    ...verdict('ready', nextLook('transient', row.looks, now), false),
    look: true,
  });

  const tooNew = TOO_NEW[platform]?.get(error.code);
  if (tooNew !== undefined) return done(verdict('ready', later(now, tooNew), false));
  if (certain && SEND_AGAIN[platform]?.includes(error.code)) return done(downForNow());

  if (targetMayBeGone) {
    if (batch.targetThere === undefined) {
      batch.askTarget = true;
      return done(verdict('ready', nextLook('target', row.looks, now), true));
    }
    if (!batch.targetThere) {
      // The platform knows a key in one target only: a row in question ends here.
      const stays = row.maybeTakenBefore !== null || !certain;
      return done(verdict(stays ? 'refused' : 'ready', stays ? null : now, true, 'target_gone'));
    }
    // It is there: as `invalid`; alone in its batch, we made the mistake.
    if (size === 1) {
      if (!certain) return done(doubt());
      batch.alarms.add('our_mistake');
      return done(verdict('refused', null, true, error.code));
    }
  } else if (NOT_LOOKED_AT.includes(error.code) && certain && !request) {
    return done(verdict('ready', now, false));
  }

  switch (error.class) {
    case 'rate':
    case 'quota': {
      const wait = countedWait(error.retryAfterMs);
      batch.noteRateMs = Math.max(batch.noteRateMs ?? 0, wait);
      return done(verdict('ready', later(now, wait), false));
    }
    case 'auth':
    case 'permission':
      return done({
        ...verdict('waiting', nextLook('account', row.looks, now), true, 'account'),
        look: true,
      });
    case 'billing':
      batch.alarms.add('billing');
      if (!certain) return done(doubt());
      return done({
        ...verdict('waiting', nextLook('billing', row.looks, now), false, 'billing'),
        look: true,
      });
    default:
  }
  if (request && size > 1 && (targetMayBeGone || HALVED.includes(error.class))) {
    // "Another one was wrong" and none is named: counted, so that such a send ends (default 20).
    const counted = NOT_LOOKED_AT.includes(error.code);
    return done({ ...verdict('ready', now, counted), batchSize: Math.floor(size / 2) });
  }
  if (!certain) return done(doubt());
  // A platform that is down, or a class the table does not know: wait until the result is too old.
  if (error.class === 'transient' || error.class === 'unknown') return done(downForNow());
  const skipped = SKIPPED.get(error.code);
  return done(
    skipped === undefined
      ? verdict('refused', null, true, error.code)
      : verdict('skipped', null, true, skipped),
  );
}

/** A result the wire refused itself: an answer about this row alone, and not an attempt. */
function refusedByWire(batch: Batch, row: SentRow, error: WireError): RowAnswer {
  const skipped = SKIPPED.get(error.code);
  const said =
    skipped === undefined
      ? verdict('refused', null, false, error.code)
      : verdict('skipped', null, false, skipped);
  return settle(batch, row, said, true, 'unknown_answer', error);
}

/** The entry of each row, in the order of the rows; null when the answer is not one for this batch. */
function entriesOf(
  rows: readonly SentRow[],
  value: SendResultsOutput,
): (WireError | null)[] | null {
  if (value.length !== rows.length) return null;
  const byKey = new Map(value.map((entry) => [entry.key, entry.error]));
  if (byKey.size !== value.length || !rows.every((row) => byKey.has(row.key))) return null;
  return rows.map((row) => byKey.get(row.key) ?? null);
}

/** Whether the answer may mean that the target is gone, for an entry or the request. */
function namesTarget(platform: ResultPlatform, error: WireError, size: number): boolean {
  if (TARGET_CODES[platform]?.includes(error.code)) return true;
  return platform === 'linkedin' && size === 1 && error.code === '400';
}

function readEntries(
  batch: Batch,
  rows: readonly SentRow[],
  entries: readonly (WireError | null)[],
): RowAnswer[] {
  const { platform } = batch;
  const aside = entries.map(
    (error) =>
      error !== null &&
      error.class === 'invalid' &&
      error.outcome === 'not_applied' &&
      REFUSED_BY_THE_WIRE[platform].includes(error.code),
  );
  const others = entries.filter((_, index) => !aside[index]);
  const size = others.length;
  const first = others[0];
  const sameForAll =
    size >= 2 &&
    others.every(
      (error) => error !== null && error.class === first?.class && error.code === first.code,
    );
  const allNotFound = size > 0 && others.every((error) => error?.class === 'notFound');
  const named = others.some((error) => error !== null && !NOT_LOOKED_AT.includes(error.code));

  return rows.map((row, index) => {
    const error = entries[index] ?? null;
    if (error === null) return sent(row);
    if (aside[index]) return refusedByWire(batch, row, error);
    // Nothing is named that could have stopped the others: the request itself is wrong.
    const unexplained = !named && NOT_LOOKED_AT.includes(error.code);
    const request = sameForAll || unexplained;
    const read: WireError = unexplained ? { ...error, class: 'invalid' } : error;
    const gone =
      allNotFound ||
      namesTarget(platform, read, size) ||
      (request && size === 1 && read.outcome === 'not_applied' && HALVED.includes(read.class));
    const answer = platformError(batch, row, read, request, size, gone);
    // What the wire said is kept, not the class it was read as.
    return unexplained && answer.error
      ? { ...answer, error: { ...answer.error, class: error.class } }
      : answer;
  });
}

/**
 * `rows` are the rows that were sent, in order. `targetThere` is given on the second call, after
 * `askTarget`: whether the target is still in the platform's list.
 */
export function readAnswer(input: {
  platform: ResultPlatform;
  rows: readonly SentRow[];
  outcome: SendOutcome;
  now: string;
  targetThere?: boolean;
}): BatchAnswer {
  const { platform, rows, outcome, now, targetThere } = input;
  const batch: Batch = {
    platform,
    now,
    targetThere,
    askTarget: false,
    noteRateMs: null,
    alarms: new Set(),
  };
  let answers: RowAnswer[];
  switch (outcome.kind) {
    case 'ok': {
      const entries = entriesOf(rows, outcome.value);
      answers =
        entries === null
          ? rows.map((row) => inDoubt(batch, row, 'unknown_answer'))
          : readEntries(batch, rows, entries);
      break;
    }
    case 'error': {
      const { error } = outcome;
      const size = rows.length;
      const gone =
        error.class === 'notFound' ||
        namesTarget(platform, error, size) ||
        (size === 1 && error.outcome === 'not_applied' && HALVED.includes(error.class));
      answers = rows.map((row) => platformError(batch, row, error, true, size, gone));
      break;
    }
    case 'not_sent':
      answers = rows.map((row) => notSent(batch, row, outcome));
      break;
    case 'lost':
      answers = rows.map((row) => inDoubt(batch, row, 'lost_answer'));
      break;
    case 'build_threw':
      answers = rows.map((row) => buildThrew(batch, row, rows.length));
      break;
  }
  return {
    rows: answers,
    askTarget: batch.askTarget,
    noteRateMs: batch.noteRateMs,
    alarms: [...batch.alarms],
  };
}
