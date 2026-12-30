// The most often a workspace may ask a tax provider for the tax of a draft (T15US11, Q15.137): each
// question costs money. And the most often one person may, so that nobody uses up the day of the
// others. Postings and their retries are not counted. Browser-safe, for the staff pages.

/** The limit key of a tenant, per UTC day, and what holds where neither plan nor override sets it. */
export const TAX_QUOTES_PER_DAY = { key: 'finance.taxQuotesPerDay', default: 2_000 } as const;

/** The same of one person. */
export const TAX_QUOTES_PER_PERSON_DAY = {
  key: 'finance.taxQuotesPerPersonPerDay',
  default: 200,
} as const;

type Limits = Readonly<Record<string, unknown>>;

function limitOf(limits: Limits, { key, default: fallback }: { key: string; default: number }) {
  const value = limits[key];
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.min(Math.floor(value), Number.MAX_SAFE_INTEGER)
    : fallback;
}

/** The quotes a tenant may ask for on one day; 0 allows none, a value that is no limit is the default. */
export const taxQuotesPerDayOf = (limits: Limits): number => limitOf(limits, TAX_QUOTES_PER_DAY);

/** The quotes one person may ask for on one day; read like the tenant's. */
export const taxQuotesPerPersonDayOf = (limits: Limits): number =>
  limitOf(limits, TAX_QUOTES_PER_PERSON_DAY);
