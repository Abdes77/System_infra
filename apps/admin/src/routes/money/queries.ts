// The queries of `/money` (`advertisingFunds.*` of the staff API) and the small helpers of the
// money screens. Money is computed by the server; here amounts are only read from typed text and
// written for a person.
import { majorToMinor } from '@erp/blocks';
import { infiniteQueryOptions, queryOptions, useQuery } from '@tanstack/react-query';
import { api, errorCode, issuesOf, meQuery } from '../../api';

export const LEDGER_PAGE = 50;
export const SEARCH_LIMIT = 20;
/** The most lines `funds.compare` takes. */
export const MAX_COMPARE_LINES = 500;

/**
 * The currencies an advertising budget can be in, for the first correction of a workspace that has
 * none. The server's list (`FUNDS_CURRENCIES`) decides; `page.test.tsx` keeps this one equal to it.
 */
export const CHARGEABLE_CURRENCIES: readonly string[] = `AED AMD AOA ARS AUD AWG AZN BAM BBD BDT
  BIF BMD BND BOB BRL BSD BWP BYN BZD CAD CDF CHF CLP CNY CRC CVE CZK DJF DKK DOP DZD EGP ETB EUR
  FJD FKP GBP GEL GIP GMD GNF GTQ GYD HKD HNL HTG ILS INR JMD JPY KES KGS KHR KMF KRW KYD KZT LKR
  LRD LSL MAD MDL MGA MKD MNT MOP MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP
  PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SEK SGD SHP SLE SRD SZL THB TJS TOP TRY TTD TWD TZS UAH
  USD UYU UZS VND VUV WST XAF XCD XCG XOF XPF ZAR ZMW`.split(/\s+/);

// The answers are read again after each action, also while the browser says it is offline: a read that
// waited for the network would keep the dialog of a failed action shut in its waiting state.
const networkMode = 'offlineFirst' as const;

export const feesQuery = () =>
  queryOptions({
    queryKey: ['money', 'fees'],
    networkMode,
    queryFn: () => api.advertisingFunds.fees.list({}),
  });

export const fundsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['money', 'tenant', tenantId, 'funds'],
    networkMode,
    queryFn: () => api.advertisingFunds.funds.get({ tenantId }),
  });

export const ledgerQuery = (tenantId: string) =>
  infiniteQueryOptions({
    queryKey: ['money', 'tenant', tenantId, 'ledger'],
    networkMode,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.advertisingFunds.funds.list({
        tenantId,
        limit: LEDGER_PAGE,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export const searchQuery = (search: string) =>
  queryOptions({
    queryKey: ['tenants', 'list', { search, limit: SEARCH_LIMIT }],
    queryFn: () => api.tenants.list({ search, limit: SEARCH_LIMIT }),
  });

/** What the signed-in member of staff may do here; the server decides again on every call. */
export function useMoneyAccess() {
  const me = useQuery(meQuery());
  const permissions = me.data?.permissions ?? [];
  return {
    state: me.isError
      ? ('error' as const)
      : !me.data
        ? ('loading' as const)
        : permissions.includes('advertising.read')
          ? ('ok' as const)
          : ('denied' as const),
    canMoney: permissions.includes('advertising.money'),
    canTenants: permissions.includes('tenants.read'),
  };
}

/** Codes of a refusal: the call changed nothing, and another answer is not on its way. */
const REFUSALS = new Set(['VALIDATION', 'CONFLICT', 'NOT_FOUND', 'FORBIDDEN', 'UNAUTHENTICATED']);
/**
 * Reasons of a `CONFLICT` that say no such thing: the work is a staff task that was begun and broke off,
 * or that goes on. It may be done, or still be done.
 */
const MAY_BE_DONE: readonly unknown[] = ['task_interrupted', 'task_pending'];
/**
 * Codes that say it of a first call only. A call that waits for its staff task is repeated (`api.ts`), and
 * the repeat may be refused before it reaches the task, or find its answer gone: the work goes on or is done.
 */
const OF_THE_REPEAT: readonly string[] = ['NOT_FOUND', 'FORBIDDEN', 'UNAUTHENTICATED'];
const reasonOf = (error: unknown): unknown =>
  (error as { data?: { reason?: unknown } } | null)?.data?.reason;
export function isRefusal(error: unknown): boolean {
  const code = errorCode(error) ?? '';
  if (code === 'CONFLICT' && MAY_BE_DONE.includes(reasonOf(error))) return false;
  const isRepeat = (error as { staffTask?: unknown } | null)?.staffTask !== undefined;
  return REFUSALS.has(code) && !(isRepeat && OF_THE_REPEAT.includes(code));
}

/** The catalog key (namespace `admin`) of what a refused or failed call says. */
export function refusalKey(error: unknown): string {
  const code = errorCode(error);
  if (code === 'CONFLICT') {
    const reason = reasonOf(error);
    if (reason === 'below_zero') return 'moneyPage.refusal.belowZero';
    if (reason === 'spend_open') return 'moneyPage.refusal.spendOpen';
  }
  if (code === 'VALIDATION') {
    return issuesOf(error)[0]?.code === 'unknown_plan'
      ? 'moneyPage.refusal.unknownPlan'
      : 'moneyPage.refusal.validation';
  }
  if (code === 'NOT_FOUND') return 'moneyPage.refusal.notFound';
  return 'moneyPage.refusal.other';
}

/** "12.5" percent is 1250 basis points, by its digits; null when it is none from 0 to 100. */
export function parsePercent(text: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const bp = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return bp <= 10_000 ? bp : null;
}

/** Basis points as the text `parsePercent` reads: 1250 is "12.5". */
export function percentText(bp: number): string {
  const whole = Math.floor(bp / 100);
  const rest = String(bp % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return rest === '' ? String(whole) : `${whole}.${rest}`;
}

/**
 * An amount of 0 or more as typed, in minor units of the currency; null when it is none, and when
 * the person's language reads it a thousand times apart ("2,500" in English).
 */
export function parseAmount(text: string, currency: string, lang: string): number | null {
  const minor = majorToMinor(text, currency, lang);
  return minor !== null && Number.isSafeInteger(minor) && minor >= 0 && !text.includes('-')
    ? minor
    : null;
}
