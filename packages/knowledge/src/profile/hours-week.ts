// The week the hour readers build: spans in minutes for each of seven days, and what may stand in
// one. Shared by the text reader (./hours-text.ts) and the JSON-LD reader (./hours-jsonld.ts).
import type { FoundDay, FoundHours } from './found.ts';

export const DAYS: readonly FoundDay[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

/** Minutes after midnight; `close` at most 23:59 and after `open`. */
export interface Span {
  readonly open: number;
  readonly close: number;
}

export const LAST_MINUTE = 23 * 60 + 59;
export const MAX_SPANS = 3;
export const ALL_DAY: readonly Span[] = [{ open: 0, close: LAST_MINUTE }];

/** The days a source has named so far, each with its spans (none: closed). Index 0 is Monday. */
export type Week = Map<number, readonly Span[]>;

/** What one source of a page says: nothing readable, contradicting hours, or a week. */
export type Reading =
  | { readonly kind: 'none' }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'hours'; readonly value: FoundHours; readonly sure: 2 | 1 | 3 };

/**
 * The closing minute of a span, or null when the pair is not believed. A time after midnight is
 * cut to 23:59, but only for an evening opening or a closing at midnight: `9-5` and `12-5` are
 * far more often hours without "pm" than a night.
 */
export function closingMinute(open: number, close: number, padded: boolean): number | null {
  if (close === 24 * 60) return LAST_MINUTE;
  if (close > open) return Math.min(close, LAST_MINUTE);
  if (close === open) return null;
  if (close === 0) return LAST_MINUTE;
  const evening = open >= 16 * 60 && close <= 6 * 60;
  const late = padded && open >= 11 * 60 && close <= 3 * 60;
  return evening || late ? LAST_MINUTE : null;
}

/** The spans sorted, or null when there are too many or two overlap or touch each other wrongly. */
export function tidySpans(spans: readonly Span[]): readonly Span[] | null {
  const sorted = [...spans].sort((a, b) => a.open - b.open || a.close - b.close);
  if (sorted.length > MAX_SPANS) return null;
  for (let index = 1; index < sorted.length; index += 1) {
    if ((sorted[index] as Span).open < (sorted[index - 1] as Span).close) return null;
  }
  return sorted;
}

export function sameSpans(a: readonly Span[], b: readonly Span[]): boolean {
  return (
    a.length === b.length &&
    a.every((span, i) => span.open === b[i]?.open && span.close === b[i]?.close)
  );
}

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** All seven days; a day the week does not name is closed. */
export function toHours(week: Week): FoundHours {
  const value = {} as FoundHours;
  DAYS.forEach((day, index) => {
    value[day] = (week.get(index) ?? []).map((span) => ({
      open: clock(span.open),
      close: clock(span.close),
    }));
  });
  return value;
}
