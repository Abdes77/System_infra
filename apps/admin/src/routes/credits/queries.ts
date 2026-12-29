// The queries and small helpers of the service credit screens (`credits.*` of the staff API).
import { currencyDigits } from '@erp/money';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api, errorCode, issuesOf } from '../../api';

export const MONTHS_PAGE = 24;
export const ROWS_PAGE = 100;

export const monthsQuery = () =>
  infiniteQueryOptions({
    queryKey: ['credits', 'months'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.credits.months({ limit: MONTHS_PAGE, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export const scheduleQuery = () =>
  queryOptions({ queryKey: ['credits', 'schedule'], queryFn: () => api.credits.schedule() });

/** The month after `YYYY-MM`; the cursor of the months list is exclusive, so it finds one month. */
function nextMonth(month: string): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return number === 12
    ? `${String(year + 1).padStart(4, '0')}-01`
    : `${String(year).padStart(4, '0')}-${String(number + 1).padStart(2, '0')}`;
}

/** One month with its state (held, source, times); null when it has no figure. */
export const monthStateQuery = (month: string) =>
  queryOptions({
    queryKey: ['credits', 'state', month],
    queryFn: async () => {
      const page = await api.credits.months({ cursor: nextMonth(month), limit: 1 });
      return page.items.find((item) => item.month === month) ?? null;
    },
  });

export const monthRowsQuery = (month: string) =>
  infiniteQueryOptions({
    queryKey: ['credits', 'rows', month],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.credits.month({ month, limit: ROWS_PAGE, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/**
 * The catalog key of the first issue code of a refused call; `not_found` for a `NOT_FOUND` answer
 * (which carries no issues), else `unknown`.
 */
export function issueKey(error: unknown): string {
  const code = issuesOf(error)[0]?.code ?? (errorCode(error) === 'NOT_FOUND' ? 'not_found' : null);
  return `creditsPage.issue.${code ?? 'unknown'}`;
}

/**
 * Money in minor units, written for its currency. The fraction digits are the platform's
 * (`currencyDigits`: two for EUR, none for JPY, three for KWD), never the browser's own; a text
 * that is no currency code shows the plain number.
 */
export function formatMinor(minor: number, currency: string, lang: string): string {
  const code = currency.trim().toUpperCase();
  if (code === '') return String(minor);
  try {
    const digits = currencyDigits(code);
    return new Intl.NumberFormat(lang, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(minor / 10 ** digits);
  } catch {
    return `${minor} ${code}`;
  }
}

export const when = (iso: string | null, lang: string): string =>
  iso ? new Date(iso).toLocaleString(lang) : '';
