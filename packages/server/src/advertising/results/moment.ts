// Which results a sale gets, and with which instants (Q41.1705, Q41.1709). Pure functions: the
// caller reads the record, its whole history and the import windows of its type.
import type { HistoryEntry } from '@erp/records';
import type { ResultKind } from './wire-shape.ts';

/** The time of one CSV import of the sale type; `endedAt` null while it runs. */
export interface ImportWindow {
  /** The user who made the import. */
  importedBy: string;
  beganAt: string;
  endedAt: string | null;
}

export interface MomentsInput {
  /** The whole history of the record, newest first. */
  history: readonly HistoryEntry[];
  /** The choice field that says where a sale stands. */
  fieldId: string;
  wonOptionId: string;
  /** The options that make a sale good; null: the binding has no rule for it. */
  qualifiedOptionIds: readonly string[] | null;
  /** The value of the field now. */
  optionNow: string | null;
  /** The instant the feature began for this tenant. */
  startedAt: string;
  /** The imports of the sale type. */
  imports: readonly ImportWindow[];
}

export interface ResultMoment {
  kind: ResultKind;
  at: string;
  /** A `qualified` that no entry shows: one second before `won`. */
  madeUp: boolean;
}

/** Why a kind was withheld. */
export type Withheld = 'imported' | 'no_time' | 'before_start' | 'restored';

export interface Moments {
  /** `qualified` before `won`. */
  results: ResultMoment[];
  /** Also set beside a result when the other kind was withheld; the reason of `won` wins. */
  counted: Withheld | null;
}

const ONE_SECOND_MS = 1000;

/** The milliseconds of an instant in text; anything else throws, never compares as "not before". */
export function msOf(instant: string): number {
  const ms = Date.parse(instant);
  if (Number.isNaN(ms)) throw new TypeError('advertising results: not an instant');
  return ms;
}

function secondBefore(instant: string): string {
  return new Date(msOf(instant) - ONE_SECOND_MS).toISOString();
}

/**
 * The instant of a made-up `qualified` once the origin of its sale is known: one second before
 * `won`, never before the origin.
 */
export function madeUpInstant(wonAt: string, originAt: string): string {
  const before = secondBefore(wonAt);
  return msOf(before) > msOf(originAt) ? before : originAt;
}

/** Why the entry that set a kind gives no result of it, or null when it gives one. */
function withheld(entry: HistoryEntry, input: MomentsInput): Withheld | null {
  const at = msOf(entry.at);
  if (at < msOf(input.startedAt)) return 'before_start';
  const byImport = input.imports.some(
    (window) =>
      entry.actor.userId === window.importedBy &&
      at >= msOf(window.beganAt) &&
      (window.endedAt === null || at <= msOf(window.endedAt)),
  );
  return byImport ? 'imported' : null;
}

export function resultMoments(input: MomentsInput): Moments {
  const { history, fieldId, wonOptionId, qualifiedOptionIds, optionNow } = input;
  const isWon = optionNow === wonOptionId;
  const isQualified = optionNow !== null && (qualifiedOptionIds?.includes(optionNow) ?? false);
  if (!isWon && !isQualified) return { results: [], counted: null };
  if (history.some((entry) => entry.action === 'delete')) {
    return { results: [], counted: 'restored' };
  }

  /** The entry, a creation or a change, set the field to one of these options. */
  const setTo = (entry: HistoryEntry, options: readonly string[]): boolean => {
    const value = entry.changes[fieldId]?.[1];
    return typeof value === 'string' && options.includes(value);
  };
  // Newest first: the newest win, and the oldest entry that made the sale good.
  const won = history.find((entry) => setTo(entry, [wonOptionId]));
  const qualified = history.findLast((entry) => setTo(entry, qualifiedOptionIds ?? []));
  if (isWon && won === undefined) return { results: [], counted: 'no_time' };
  // Last won before the switch: a customer from before it, also when opened again as good since.
  // Won anew after the switch it is taken like any other sale.
  if (won !== undefined && msOf(won.at) < msOf(input.startedAt)) {
    return { results: [], counted: 'before_start' };
  }

  const results: ResultMoment[] = [];
  const wonReason = isWon && won !== undefined ? withheld(won, input) : null;
  let qualifiedReason: Withheld | null = null;
  if (qualifiedOptionIds !== null) {
    if (qualified !== undefined) {
      qualifiedReason = withheld(qualified, input);
      if (qualifiedReason === null) {
        results.push({ kind: 'qualified', at: qualified.at, madeUp: false });
      }
    } else if (!isWon) {
      qualifiedReason = 'no_time';
    } else if (won !== undefined && wonReason === null) {
      // Never qualified by its history. Not held against `startedAt`; an imported win makes none.
      results.push({ kind: 'qualified', at: secondBefore(won.at), madeUp: true });
    }
  }
  if (isWon && won !== undefined && wonReason === null) {
    results.push({ kind: 'won', at: won.at, madeUp: false });
  }
  return { results, counted: wonReason ?? qualifiedReason };
}
