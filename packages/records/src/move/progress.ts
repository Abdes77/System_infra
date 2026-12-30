// The JSON kept with a move in `progress` (docs/design/part-33.md 3.2). Read it only through
// `progressOf`: a damaged value never stops a run.

export interface UnfitValue {
  recordId: string;
  /** When it was found, ISO 8601. */
  at: string;
}

/** The stages of a `copying` type after its copy, in `progress.stage`; none while it is copied. */
export const COPIED = 'copied';
export const CHECKING = 'checking';
export const CHECKED = 'checked';

export interface MoveProgress {
  stage?: string;
  cursor?: string;
  copied: number;
  total: number;
  /** Sequence numbers are decimal strings, as the driver gives `bigint`. */
  copiedSeq: string;
  /**
   * Every change noted up to here is compared; what is noted after it is for the next look. Drawn
   * behind the fence only (`drawLine` of check.ts).
   */
  verifiedSeq: string;
  checkCursor?: string;
  /** The rows the ranges of the full check had, on each side. */
  checkedSource?: number;
  checkedTarget?: number;
  /** When the table was asked to be vacuumed, once its copy is whole. */
  vacuumAskedAt?: string;
  /** While `ready`: the next `verifiedSeq`, and up to where the notes before it are compared. */
  lineSeq?: string;
  lineCursor?: string;
  /** Notes up to `verifiedSeq` are being deleted. */
  clearing?: boolean;
  countCursor?: string;
  /** The end of a counted range that differed and is compared by checksum. */
  countUntil?: string;
  countedAt?: string;
  /** How often what is compared now was copied again. */
  rounds?: number;
  windowMs?: number;
  lockWaitMs?: number;
  sliceAt?: string;
  emptying?: boolean;
  cleanCursor?: string;
  /** Field ids whose key is still to be taken out of `extra`. */
  strip?: string[];
  fillCursor?: string;
  /** Keyed by field id. */
  unfit?: Record<string, UnfitValue>;
  configVersion?: number;
  /** The staff requests already acted on, by their time. */
  answered: { confirmedAt?: string; cancelAt?: string; retryAt?: string };
  /** A request or a move closed without one on the way. */
  withdrawn?: { code: string | null; at: string };
}

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
/** A time as a string that `Date` reads. */
const time = (v: unknown): string | undefined =>
  typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : undefined;
const count = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
const sequence = (v: unknown): string | undefined =>
  typeof v === 'string' && /^\d+$/.test(v) ? v : undefined;

/** The members of `v` that have a value. */
function present<T extends object>(v: T): Partial<T> {
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) as Partial<T>;
}

function unfitOf(v: unknown): MoveProgress['unfit'] {
  if (!isObject(v)) return undefined;
  const entries: [string, UnfitValue][] = [];
  for (const [fieldId, entry] of Object.entries(v)) {
    if (!isObject(entry)) continue;
    const recordId = text(entry.recordId);
    const at = time(entry.at);
    if (recordId !== undefined && at !== undefined) entries.push([fieldId, { recordId, at }]);
  }
  return Object.fromEntries(entries);
}

function withdrawnOf(v: unknown): MoveProgress['withdrawn'] {
  if (!isObject(v)) return undefined;
  const at = time(v.at);
  return at === undefined ? undefined : { code: text(v.code) ?? null, at };
}

/** The progress in `json`; a member of the wrong kind takes its default (0, absent). */
export function progressOf(json: unknown): MoveProgress {
  const v: Json = isObject(json) ? json : {};
  const answered: Json = isObject(v.answered) ? v.answered : {};
  return {
    ...present({
      stage: text(v.stage),
      cursor: text(v.cursor),
      checkCursor: text(v.checkCursor),
      checkedSource: count(v.checkedSource),
      checkedTarget: count(v.checkedTarget),
      vacuumAskedAt: time(v.vacuumAskedAt),
      lineSeq: sequence(v.lineSeq),
      lineCursor: sequence(v.lineCursor),
      clearing: typeof v.clearing === 'boolean' ? v.clearing : undefined,
      countCursor: text(v.countCursor),
      countUntil: text(v.countUntil),
      countedAt: time(v.countedAt),
      rounds: count(v.rounds),
      windowMs: count(v.windowMs),
      lockWaitMs: count(v.lockWaitMs),
      sliceAt: time(v.sliceAt),
      emptying: typeof v.emptying === 'boolean' ? v.emptying : undefined,
      cleanCursor: text(v.cleanCursor),
      strip: Array.isArray(v.strip)
        ? v.strip.filter((x): x is string => typeof x === 'string')
        : undefined,
      fillCursor: text(v.fillCursor),
      unfit: unfitOf(v.unfit),
      configVersion: count(v.configVersion),
      withdrawn: withdrawnOf(v.withdrawn),
    }),
    copied: count(v.copied) ?? 0,
    total: count(v.total) ?? 0,
    copiedSeq: sequence(v.copiedSeq) ?? '0',
    verifiedSeq: sequence(v.verifiedSeq) ?? '0',
    answered: present({
      confirmedAt: time(answered.confirmedAt),
      cancelAt: time(answered.cancelAt),
      retryAt: time(answered.retryAt),
    }),
  };
}
