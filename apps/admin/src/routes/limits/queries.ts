// The query of `/limits`, the range of its address (`?days=1|7|30`) and how a day of the server is
// written (the usage tab writes it the same way).
import { queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

export const RANGES = [1, 7, 30] as const;
export type Range = (typeof RANGES)[number];
export const DEFAULT_RANGE: Range = 7;
/** The most rows `limits.report` answers (a test reads the server's number). */
export const MAX_ROWS = 500;

/** The search parameters of `/limits`; an unknown value is dropped, so the default holds. */
export function validateLimitsSearch(raw: Record<string, unknown>): { days?: Range } {
  const days = RANGES.find((range) => range === raw.days || String(range) === raw.days);
  return days ? { days } : {};
}

export const reportQuery = (days: Range) =>
  queryOptions({
    queryKey: ['limits', 'report', days],
    queryFn: () => api.limits.report({ days }),
  });

/** A day `YYYY-MM-DD` of the server (a UTC day) in the user's language. */
export const dayText = (day: string, language: string): string =>
  new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );
