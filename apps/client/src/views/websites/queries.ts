// The reads of the page *Website visitors*, in the app's query client (where its `loadData` puts
// them), and the days it asks for.
import { queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

export type Site = Awaited<ReturnType<typeof api.sites.list>>['sites'][number];
export type Figures = Awaited<ReturnType<typeof api.siteVisitors.figures>>;

/** Days (UTC), both included. */
export interface Days {
  from: string;
  to: string;
}

/** The choices of time, in days; today is one of them. */
export const SPANS = [7, 28, 90] as const;
export type Span = (typeof SPANS)[number];
export const FIRST_SPAN: Span = 28;

const DAY_MS = 86_400_000;
const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

/** The last `span` days, today included. */
export const lastDays = (span: Span, now = Date.now()): Days => ({
  from: dayOf(now - (span - 1) * DAY_MS),
  to: dayOf(now),
});

/** Visits are counted once a minute: an answer is no older than that. */
const FRESH_MS = 60_000;
const ONCE = { staleTime: FRESH_MS, retryOnMount: false, networkMode: 'always' } as const;

export const sitesQuery = () =>
  queryOptions({ queryKey: ['websites', 'list'], queryFn: () => api.sites.list(), ...ONCE });

/** Each choice is an entry of its own, so an answer never stands under another choice. */
export const figuresQuery = (siteId: string, { from, to }: Days) =>
  queryOptions({
    queryKey: ['websites', 'figures', siteId, from, to],
    queryFn: () => api.siteVisitors.figures({ siteId, from, to }),
    ...ONCE,
  });
